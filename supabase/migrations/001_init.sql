-- ============================================================================
-- Spencer Mobiles Spinning Wheel Contest - Supabase PostgreSQL Schema & RLS
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Participants Table
create table if not exists public.participants (
  id uuid primary key default gen_random_uuid(),
  phone_number text not null unique,
  created_at timestamptz not null default now(),
  terms_accepted boolean not null default false check (terms_accepted = true),
  terms_accepted_at timestamptz not null default now(),
  participation_status text not null default 'registered'
    check (participation_status in ('registered', 'spun', 'blocked')),
  constraint participants_phone_e164_chk check (phone_number ~ '^\+[1-9]\d{6,14}$')
);

create index if not exists idx_participants_created_at
  on public.participants (created_at desc);

-- 2. Contest Settings Singleton Table
create table if not exists public.contest_settings (
  id integer primary key default 1 check (id = 1),
  contest_status text not null default 'active'
    check (contest_status in ('active', 'paused', 'closed')),
  total_spins integer not null default 0 check (total_spins >= 0),
  prize_configuration jsonb not null,
  remaining_prize_inventory jsonb not null,
  updated_at timestamptz not null default now()
);

-- Seed exact existing prize configuration and preset allocation rule (every 10th spin -> Phone Case)
insert into public.contest_settings (
  id,
  contest_status,
  total_spins,
  prize_configuration,
  remaining_prize_inventory
)
values (
  1,
  'active',
  0,
  '{
    "allocation_rule": "every_nth_spin",
    "every_nth_spin": 10,
    "nth_prize_name": "Phone Case",
    "fallback_outcome": "Better Luck Next Time",
    "segments": [
      { "id": "airpods", "name": "AirPods", "category": "Audio" },
      { "id": "better-luck-1", "name": "Better Luck Next Time", "category": "Non-Winning" },
      { "id": "headset", "name": "Wired Headset", "category": "Audio" },
      { "id": "phone-case", "name": "Phone Case", "category": "Protection" },
      { "id": "screen-guard", "name": "Screen Guard", "category": "Display Care" },
      { "id": "better-luck-2", "name": "Better Luck Next Time", "category": "Non-Winning" },
      { "id": "voucher", "name": "Purchase Voucher", "category": "Store Credit" }
    ],
    "categories": {
      "AirPods": "Audio",
      "Wired Headset": "Audio",
      "Phone Case": "Protection",
      "Screen Guard": "Display Care",
      "Purchase Voucher": "Store Credit",
      "Better Luck Next Time": "Non-Winning"
    }
  }'::jsonb,
  '{
    "AirPods": 0,
    "Wired Headset": 0,
    "Phone Case": 100,
    "Screen Guard": 0,
    "Purchase Voucher": 0
  }'::jsonb
)
on conflict (id) do nothing;

-- 3. Spin Records Table
create table if not exists public.spin_records (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null unique references public.participants(id) on delete cascade,
  spin_number integer not null unique check (spin_number > 0),
  prize_name text not null,
  prize_category text not null,
  created_at timestamptz not null default now(),
  prize_claim_status text not null default 'Not Applicable'
    check (prize_claim_status in ('Not Applicable', 'Pending', 'Screenshot Received', 'Verified', 'Rejected', 'Delivered')),
  verification_status text not null default 'Unverified'
    check (verification_status in ('Unverified', 'Pending', 'Verified', 'Rejected')),
  delivery_status text not null default 'Not Applicable'
    check (delivery_status in ('Not Applicable', 'Pending', 'Delivered')),
  idempotency_key text unique
);

create index if not exists idx_spin_records_created_at
  on public.spin_records (created_at desc);

create index if not exists idx_spin_records_prize_claim
  on public.spin_records (prize_name, prize_claim_status);

-- 4. Admin Users Table (linked to Supabase Auth users)
create table if not exists public.admin_users (
  id uuid primary key references auth.users(id) on delete cascade,
  admin_role text not null default 'admin'
    check (admin_role in ('super_admin', 'admin', 'moderator')),
  created_at timestamptz not null default now()
);

-- 5. Rate-Limiting Table (used server-side by Edge Function only)
create table if not exists public.spin_rate_limits (
  rate_key text primary key,
  window_start timestamptz not null default now(),
  request_count integer not null default 1 check (request_count >= 1)
);

-- ============================================================================
-- Helper & Transactional Functions
-- ============================================================================

create or replace function public.is_contest_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_users au
    where au.id = auth.uid()
  );
$$;

revoke all on function public.is_contest_admin() from public;
grant execute on function public.is_contest_admin() to authenticated;

create or replace function public.check_spin_rate_limit(
  p_rate_key text,
  p_max_requests integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_row public.spin_rate_limits%rowtype;
begin
  if p_rate_key is null or length(trim(p_rate_key)) = 0 then
    return true;
  end if;

  insert into public.spin_rate_limits (rate_key, window_start, request_count)
  values (p_rate_key, v_now, 1)
  on conflict (rate_key) do update
  set
    request_count = case
      when public.spin_rate_limits.window_start + make_interval(secs => p_window_seconds) <= v_now
        then 1
      else public.spin_rate_limits.request_count + 1
    end,
    window_start = case
      when public.spin_rate_limits.window_start + make_interval(secs => p_window_seconds) <= v_now
        then v_now
      else public.spin_rate_limits.window_start
    end
  returning * into v_row;

  return v_row.request_count <= p_max_requests;
end;
$$;

revoke all on function public.check_spin_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.check_spin_rate_limit(text, integer, integer) to service_role;

create or replace function public.process_spin_attempt(
  p_phone_number text,
  p_terms_accepted boolean,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_settings public.contest_settings%rowtype;
  v_existing_participant public.participants%rowtype;
  v_existing_spin public.spin_records%rowtype;
  v_participant_id uuid;
  v_next_spin integer;
  v_every_nth integer;
  v_nth_prize text;
  v_fallback_outcome text;
  v_inventory jsonb;
  v_remaining integer;
  v_prize_name text;
  v_prize_category text;
  v_claim_status text;
  v_verif_status text;
  v_deliv_status text;
  v_spin_ts timestamptz := now();
begin
  if p_phone_number is null or p_phone_number !~ '^\+[1-9]\d{6,14}$' then
    return jsonb_build_object(
      'ok', false,
      'code', 'INVALID_PHONE',
      'message', 'Please enter a valid mobile number in international format.'
    );
  end if;

  if p_terms_accepted is distinct from true then
    return jsonb_build_object(
      'ok', false,
      'code', 'TERMS_REQUIRED',
      'message', 'You must accept the contest terms and conditions before spinning.'
    );
  end if;

  -- Idempotent replay protection for network retries
  if p_idempotency_key is not null and length(trim(p_idempotency_key)) > 0 then
    select sr.*
      into v_existing_spin
      from public.spin_records sr
     where sr.idempotency_key = p_idempotency_key;

    if found then
      select p.*
        into v_existing_participant
        from public.participants p
       where p.id = v_existing_spin.participant_id;

      if v_existing_participant.phone_number = p_phone_number then
        return jsonb_build_object(
          'ok', true,
          'idempotent_replay', true,
          'participant_id', v_existing_participant.id,
          'phone_number', v_existing_participant.phone_number,
          'spin_number', v_existing_spin.spin_number,
          'prize_name', v_existing_spin.prize_name,
          'prize_category', v_existing_spin.prize_category,
          'created_at', v_existing_spin.created_at
        );
      end if;

      return jsonb_build_object(
        'ok', false,
        'code', 'DUPLICATE_REQUEST',
        'message', 'This spin request key is already associated with another participant.'
      );
    end if;
  end if;

  -- Serialize global spin counter and inventory updates safely across concurrent requests
  select *
    into v_settings
    from public.contest_settings
   where id = 1
   for update;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'code', 'CONTEST_CONFIG_MISSING',
      'message', 'Contest settings are not initialized.'
    );
  end if;

  if v_settings.contest_status <> 'active' then
    return jsonb_build_object(
      'ok', false,
      'code', 'CONTEST_CLOSED',
      'message', 'The Spencer Mobiles Spinning Wheel Contest is currently closed.'
    );
  end if;

  -- Check if normalized mobile number has already registered or participated
  select *
    into v_existing_participant
    from public.participants
   where phone_number = p_phone_number
   for update;

  if found then
    if v_existing_participant.participation_status <> 'registered'
       or exists (select 1 from public.spin_records sr where sr.participant_id = v_existing_participant.id) then
      return jsonb_build_object(
        'ok', false,
        'code', 'ALREADY_PARTICIPATED',
        'message', 'You have already participated in this contest. Thank you for participating!'
      );
    end if;

    v_participant_id := v_existing_participant.id;
    update public.participants
       set participation_status = 'spun',
           terms_accepted = true,
           terms_accepted_at = coalesce(terms_accepted_at, v_spin_ts)
     where id = v_participant_id;
  else
    insert into public.participants (
      phone_number,
      terms_accepted,
      terms_accepted_at,
      participation_status
    )
    values (
      p_phone_number,
      true,
      v_spin_ts,
      'spun'
    )
    returning id into v_participant_id;
  end if;

  v_next_spin := v_settings.total_spins + 1;
  v_every_nth := coalesce((v_settings.prize_configuration->>'every_nth_spin')::integer, 10);
  v_nth_prize := coalesce(v_settings.prize_configuration->>'nth_prize_name', 'Phone Case');
  v_fallback_outcome := coalesce(v_settings.prize_configuration->>'fallback_outcome', 'Better Luck Next Time');
  v_inventory := coalesce(v_settings.remaining_prize_inventory, '{}'::jsonb);
  v_remaining := coalesce((v_inventory->>v_nth_prize)::integer, 0);

  if v_every_nth > 0 and (v_next_spin % v_every_nth = 0) and v_remaining > 0 then
    v_prize_name := v_nth_prize;
    v_prize_category := coalesce(v_settings.prize_configuration->'categories'->>v_nth_prize, 'Protection');
    v_inventory := jsonb_set(v_inventory, array[v_nth_prize], to_jsonb(v_remaining - 1), true);
    v_claim_status := 'Pending';
    v_verif_status := 'Pending';
    v_deliv_status := 'Pending';
  else
    v_prize_name := v_fallback_outcome;
    v_prize_category := coalesce(v_settings.prize_configuration->'categories'->>v_fallback_outcome, 'Non-Winning');
    v_claim_status := 'Not Applicable';
    v_verif_status := 'Unverified';
    v_deliv_status := 'Not Applicable';
  end if;

  update public.contest_settings
     set total_spins = v_next_spin,
         remaining_prize_inventory = v_inventory,
         updated_at = v_spin_ts
   where id = 1;

  insert into public.spin_records (
    participant_id,
    spin_number,
    prize_name,
    prize_category,
    created_at,
    prize_claim_status,
    verification_status,
    delivery_status,
    idempotency_key
  )
  values (
    v_participant_id,
    v_next_spin,
    v_prize_name,
    v_prize_category,
    v_spin_ts,
    v_claim_status,
    v_verif_status,
    v_deliv_status,
    nullif(trim(coalesce(p_idempotency_key, '')), '')
  );

  return jsonb_build_object(
    'ok', true,
    'idempotent_replay', false,
    'participant_id', v_participant_id,
    'phone_number', p_phone_number,
    'spin_number', v_next_spin,
    'prize_name', v_prize_name,
    'prize_category', v_prize_category,
    'created_at', v_spin_ts
  );
exception
  when unique_violation then
    return jsonb_build_object(
      'ok', false,
      'code', 'ALREADY_PARTICIPATED',
      'message', 'You have already participated in this contest. Thank you for participating!'
    );
end;
$$;

revoke all on function public.process_spin_attempt(text, boolean, text) from public, anon, authenticated;
grant execute on function public.process_spin_attempt(text, boolean, text) to service_role;

-- ============================================================================
-- Strict Row Level Security (RLS)
-- ============================================================================

alter table public.participants enable row level security;
alter table public.spin_records enable row level security;
alter table public.contest_settings enable row level security;
alter table public.admin_users enable row level security;
alter table public.spin_rate_limits enable row level security;

-- Participants: only verified admins can read/update; public has NO access
drop policy if exists "Admins can read participants" on public.participants;
create policy "Admins can read participants"
  on public.participants
  for select
  to authenticated
  using (public.is_contest_admin());

drop policy if exists "Admins can update participants" on public.participants;
create policy "Admins can update participants"
  on public.participants
  for update
  to authenticated
  using (public.is_contest_admin())
  with check (public.is_contest_admin());

-- Spin Records: only verified admins can read/update claim statuses; public has NO access
drop policy if exists "Admins can read spin_records" on public.spin_records;
create policy "Admins can read spin_records"
  on public.spin_records
  for select
  to authenticated
  using (public.is_contest_admin());

drop policy if exists "Admins can update spin_records" on public.spin_records;
create policy "Admins can update spin_records"
  on public.spin_records
  for update
  to authenticated
  using (public.is_contest_admin())
  with check (public.is_contest_admin());

-- Contest Settings: only verified admins can read/update directly; public uses Edge Function
drop policy if exists "Admins can read contest_settings" on public.contest_settings;
create policy "Admins can read contest_settings"
  on public.contest_settings
  for select
  to authenticated
  using (public.is_contest_admin());

drop policy if exists "Admins can update contest_settings" on public.contest_settings;
create policy "Admins can update contest_settings"
  on public.contest_settings
  for update
  to authenticated
  using (public.is_contest_admin())
  with check (public.is_contest_admin());

-- Grant table privileges to authenticated role (RLS policies enforce row-level admin access)
grant usage on schema public to authenticated, service_role;
grant select on public.admin_users to authenticated;
grant select, update on public.participants to authenticated;
grant select, update on public.spin_records to authenticated;
grant select, update on public.contest_settings to authenticated;

-- Grant table privileges to service_role (used exclusively inside Supabase Edge Functions)
grant select, insert, update, delete on public.participants to service_role;
grant select, insert, update, delete on public.spin_records to service_role;
grant select, insert, update, delete on public.contest_settings to service_role;
grant select, insert, update, delete on public.admin_users to service_role;
grant select, insert, update, delete on public.spin_rate_limits to service_role;

-- Admin Users: authenticated users can check only their own row
drop policy if exists "Users can check own admin role" on public.admin_users;
create policy "Users can check own admin role"
  on public.admin_users
  for select
  to authenticated
  using (id = auth.uid());
