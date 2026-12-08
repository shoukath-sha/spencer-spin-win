-- ============================================================================
-- Spencer Mobiles Christmas Contest Upgrade - Additive Migration 002
-- Safely adds participant full_name and the 4-parameter process_spin_attempt()
-- while preserving existing records and temporarily keeping the 3-parameter
-- overload until the updated Edge Function is deployed and verified.
-- ============================================================================

alter table public.participants
  add column if not exists full_name text;

alter table public.participants
  drop constraint if exists participants_full_name_chk;

alter table public.participants
  add constraint participants_full_name_chk
  check (
    full_name is null
    or (char_length(trim(full_name)) >= 2 and char_length(trim(full_name)) <= 80)
  );

-- Create 4-parameter process_spin_attempt without DEFAULT values so it does not
-- collide with the existing 3-parameter overload while the old Edge Function is live.
create or replace function public.process_spin_attempt(
  p_phone_number text,
  p_terms_accepted boolean,
  p_idempotency_key text,
  p_full_name text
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
  v_clean_name text;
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
  v_clean_name := nullif(regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g'), '');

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
          'full_name', coalesce(v_existing_participant.full_name, v_clean_name),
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

    v_clean_name := coalesce(
      nullif(regexp_replace(trim(coalesce(v_existing_participant.full_name, '')), '\s+', ' ', 'g'), ''),
      v_clean_name
    );
    if v_clean_name is null or char_length(v_clean_name) < 2 or char_length(v_clean_name) > 80 then
      return jsonb_build_object(
        'ok', false,
        'code', 'INVALID_NAME',
        'message', 'Please enter a valid full name (2 to 80 characters).'
      );
    end if;

    v_participant_id := v_existing_participant.id;
    update public.participants
       set full_name = coalesce(nullif(trim(full_name), ''), v_clean_name),
           participation_status = 'spun',
           terms_accepted = true,
           terms_accepted_at = coalesce(terms_accepted_at, v_spin_ts)
     where id = v_participant_id;
  else
    if v_clean_name is null or char_length(v_clean_name) < 2 or char_length(v_clean_name) > 80 then
      return jsonb_build_object(
        'ok', false,
        'code', 'INVALID_NAME',
        'message', 'Please enter a valid full name (2 to 80 characters).'
      );
    end if;

    insert into public.participants (
      full_name,
      phone_number,
      terms_accepted,
      terms_accepted_at,
      participation_status
    )
    values (
      v_clean_name,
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
    'full_name', v_clean_name,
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

revoke all on function public.process_spin_attempt(text, boolean, text, text) from public, anon, authenticated;
grant execute on function public.process_spin_attempt(text, boolean, text, text) to service_role;
