-- Apply after sql/schema.sql, sql/rpcs.sql, sql/athlete_checkout.sql, and sql/registration_reconciliation.sql.
-- Enables tournament owners and admins to add single or bulk manual entries (athletes / doubles pairs)
-- directly into Supabase, and later confirm/waive/reject pending manual entries.
begin;

create or replace function public.add_manual_vt_entries(
  p_event uuid,
  p_entries jsonb,
  p_settlement text default 'paid',
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_event public.tournament_events%rowtype;
  v_tour public.tournaments%rowtype;
  v_item jsonb;
  v_now timestamptz := now();
  v_clean_note text := nullif(trim(p_note), '');
  v_settlement text := coalesce(nullif(trim(p_settlement), ''), 'paid');
  v_batch_size int;
  v_active_regs int;
  v_confirmed_entries int;
  v_status text;
  v_pay_status text;
  v_pay_amount numeric(12, 2);
  v_name text;
  v_partner text;
  v_club text;
  v_phone text;
  v_notes text;
  v_team_name text;
  v_athlete_id uuid;
  v_partner_id uuid;
  v_reg_id uuid;
  v_entry_id uuid;
  v_ref text;
  v_reg_ids uuid[] := '{}'::uuid[];
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  if v_settlement not in ('paid', 'waived', 'pending') then
    raise exception 'INVALID_SETTLEMENT';
  end if;

  if p_entries is null
     or jsonb_typeof(p_entries) <> 'array'
     or jsonb_array_length(p_entries) < 1
     or jsonb_array_length(p_entries) > 128 then
    raise exception 'INVALID_ENTRIES';
  end if;

  -- Lock event row and verify tournament manager permission on server side.
  select e.*
  into v_event
  from public.tournament_events e
  where e.id = p_event
    and public.can_manage_tournament(e.tournament_id)
  for update;

  if not found then
    raise exception 'FORBIDDEN';
  end if;

  select *
  into strict v_tour
  from public.tournaments
  where id = v_event.tournament_id
  for share;

  if v_tour.status not in ('draft', 'registration_open', 'registration_closed') then
    raise exception 'TOURNAMENT_LOCKED';
  end if;

  if exists (select 1 from public.tournament_matches where event_id = v_event.id) then
    raise exception 'DRAW_LOCKED';
  end if;

  v_batch_size := jsonb_array_length(p_entries);

  select count(*)
  into v_active_regs
  from public.tournament_registrations
  where event_id = v_event.id
    and (
      status = 'approved'
      or (status = 'pending' and (waitlist_expires_at is null or waitlist_expires_at > v_now))
    );

  select count(*)
  into v_confirmed_entries
  from public.tournament_entries
  where event_id = v_event.id
    and status = 'confirmed';

  if greatest(v_active_regs, v_confirmed_entries) + v_batch_size > v_event.max_entries then
    raise exception 'QUOTA_EXCEEDED';
  end if;

  if v_settlement = 'paid' then
    v_status := 'approved';
    v_pay_status := case when v_event.registration_fee = 0 then 'waived' else 'paid' end;
    v_pay_amount := v_event.registration_fee;
  elsif v_settlement = 'waived' then
    v_status := 'approved';
    v_pay_status := 'waived';
    v_pay_amount := 0;
  else
    v_status := 'pending';
    v_pay_status := case when v_event.registration_fee = 0 then 'waived' else 'unpaid' end;
    v_pay_amount := v_event.registration_fee;
  end if;

  for v_item in select value from jsonb_array_elements(p_entries) loop
    v_name := nullif(trim(coalesce(v_item->>'athlete_name', '')), '');
    v_partner := nullif(trim(coalesce(v_item->>'partner_name', '')), '');
    v_club := nullif(trim(coalesce(v_item->>'club', '')), '');
    v_phone := nullif(regexp_replace(trim(coalesce(v_item->>'phone', '')), '[\s.\-]+', '', 'g'), '');

    if v_name is null then
      raise exception 'INVALID_PLAYER';
    end if;

    if v_event.event_type in ('md', 'wd', 'xd') then
      if v_partner is null then
        raise exception 'PARTNER_REQUIRED';
      end if;
    else
      v_partner := null;
    end if;

    insert into public.athletes (full_name, display_name, phone, club)
    values (v_name, v_name, v_phone, v_club)
    returning id into v_athlete_id;

    if v_partner is not null then
      insert into public.athletes (full_name, display_name, club)
      values (v_partner, v_partner, v_club)
      returning id into v_partner_id;
    else
      v_partner_id := null;
    end if;

    v_team_name := case
      when v_partner is not null then v_name || ' / ' || v_partner
      else v_name
    end;

    v_reg_id := gen_random_uuid();
    v_ref := 'MAN' || upper(left(replace(v_reg_id::text, '-', ''), 13));
    v_notes := case
      when v_phone is not null then 'BTC thêm thủ công · Contact ' || v_phone
      else 'BTC thêm thủ công'
    end;

    insert into public.tournament_registrations (
      id,
      tournament_id,
      event_id,
      athlete_id,
      partner_id,
      partner_name,
      team_name,
      club,
      status,
      payment_status,
      payment_amount,
      payment_ref,
      waitlist_expires_at,
      notes,
      admin_notes,
      registered_at,
      reviewed_at,
      reviewed_by
    )
    values (
      v_reg_id,
      v_event.tournament_id,
      v_event.id,
      v_athlete_id,
      v_partner_id,
      v_partner,
      v_team_name,
      v_club,
      v_status,
      v_pay_status,
      v_pay_amount,
      v_ref,
      null,
      v_notes,
      v_clean_note,
      v_now,
      case when v_status = 'approved' then v_now else null end,
      case when v_status = 'approved' then auth.uid() else null end
    );

    if v_status = 'approved' then
      insert into public.tournament_entries (
        tournament_id,
        event_id,
        registration_id,
        name,
        club,
        status
      )
      values (
        v_event.tournament_id,
        v_event.id,
        v_reg_id,
        v_team_name,
        v_club,
        'confirmed'
      )
      returning id into v_entry_id;

      insert into public.tournament_entry_members (entry_id, athlete_id, member_order)
      values (v_entry_id, v_athlete_id, 1);

      if v_partner_id is not null then
        insert into public.tournament_entry_members (entry_id, athlete_id, member_order)
        values (v_entry_id, v_partner_id, 2);
      end if;
    end if;

    v_reg_ids := array_append(v_reg_ids, v_reg_id);
  end loop;

  insert into public.activity_logs (user_id, tournament_id, action, details)
  values (
    auth.uid(),
    v_event.tournament_id,
    'ADD_MANUAL_ENTRIES',
    jsonb_build_object(
      'event_id', v_event.id,
      'inserted_count', coalesce(array_length(v_reg_ids, 1), 0),
      'settlement', v_settlement,
      'status', v_status,
      'payment_status', v_pay_status,
      'note', v_clean_note
    )
  );

  return jsonb_build_object(
    'success', true,
    'inserted_count', coalesce(array_length(v_reg_ids, 1), 0),
    'status', v_status,
    'payment_status', v_pay_status,
    'registration_ids', to_jsonb(coalesce(v_reg_ids, '{}'::uuid[]))
  );
end;
$$;

create or replace function public.confirm_manual_vt_registration(
  p_registration uuid,
  p_approve boolean,
  p_waive boolean default false,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_event public.tournament_events%rowtype;
  v_tour public.tournaments%rowtype;
  v_reg public.tournament_registrations%rowtype;
  v_athlete public.athletes%rowtype;
  v_partner_id uuid;
  v_entry_id uuid;
  v_now timestamptz := now();
  v_clean_note text := nullif(trim(p_note), '');
  v_pay_status text;
  v_pay_amount numeric(12, 2);
  v_reason text;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  if p_approve is null then
    raise exception 'DECISION_REQUIRED';
  end if;

  select e.*
  into v_event
  from public.tournament_events e
  join public.tournament_registrations r
    on r.event_id = e.id and r.tournament_id = e.tournament_id
  where r.id = p_registration
    and public.can_manage_tournament(r.tournament_id)
  for update of e;

  if not found then
    raise exception 'FORBIDDEN';
  end if;

  select *
  into strict v_reg
  from public.tournament_registrations
  where id = p_registration
  for update;

  select *
  into strict v_tour
  from public.tournaments
  where id = v_reg.tournament_id
  for share;

  if coalesce(v_reg.payment_ref, '') not like 'MAN%' then
    raise exception 'INVALID_REGISTRATION_STATE';
  end if;

  if v_reg.status = 'approved' and v_reg.payment_status in ('paid', 'waived') then
    if not p_approve then
      raise exception 'ALREADY_APPROVED';
    end if;
    select id into strict v_entry_id from public.tournament_entries where registration_id = v_reg.id;
    return jsonb_build_object(
      'success', true,
      'registration_id', v_reg.id,
      'status', 'approved',
      'payment_status', v_reg.payment_status,
      'entry_id', v_entry_id,
      'reviewed_at', v_reg.reviewed_at,
      'admin_notes', v_reg.admin_notes
    );
  end if;

  if v_tour.status not in ('draft', 'registration_open', 'registration_closed') then
    raise exception 'TOURNAMENT_LOCKED';
  end if;

  if exists (select 1 from public.tournament_matches where event_id = v_event.id) then
    raise exception 'DRAW_LOCKED';
  end if;

  if v_reg.status is null or v_reg.status not in ('pending', 'waitlisted') then
    raise exception 'INVALID_REGISTRATION_STATE';
  end if;

  if p_approve then
    if v_reg.status = 'waitlisted' and (
      select count(*)
      from public.tournament_registrations
      where event_id = v_event.id
        and (
          status = 'approved'
          or (status = 'pending' and (waitlist_expires_at is null or waitlist_expires_at > v_now))
        )
    ) >= v_event.max_entries then
      raise exception 'QUOTA_EXCEEDED';
    end if;

    if (
      select count(*)
      from public.tournament_entries
      where event_id = v_event.id and status = 'confirmed'
    ) >= v_event.max_entries then
      raise exception 'QUOTA_EXCEEDED';
    end if;

    select * into v_athlete from public.athletes where id = v_reg.athlete_id;

    v_partner_id := v_reg.partner_id;
    if v_event.event_type in ('md', 'wd', 'xd')
       and v_partner_id is null
       and nullif(trim(v_reg.partner_name), '') is not null then
      insert into public.athletes (full_name, display_name, club)
      values (trim(v_reg.partner_name), trim(v_reg.partner_name), nullif(trim(v_reg.club), ''))
      returning id into v_partner_id;
    end if;

    if v_event.event_type in ('md', 'wd', 'xd')
       and (v_partner_id is null or v_partner_id = v_reg.athlete_id) then
      raise exception 'PARTNER_REQUIRED';
    end if;

    v_pay_status := case
      when coalesce(p_waive, false) or v_event.registration_fee = 0 then 'waived'
      else 'paid'
    end;
    v_pay_amount := case
      when coalesce(p_waive, false) then 0
      else v_event.registration_fee
    end;

    update public.tournament_registrations
    set status = 'approved',
        payment_status = v_pay_status,
        payment_amount = v_pay_amount,
        partner_id = coalesce(v_partner_id, partner_id),
        waitlist_expires_at = null,
        reviewed_at = v_now,
        reviewed_by = auth.uid(),
        admin_notes = coalesce(v_clean_note, admin_notes)
    where id = v_reg.id;

    select id
    into v_entry_id
    from public.tournament_entries
    where registration_id = v_reg.id
    order by created_at asc
    limit 1
    for update;

    if v_entry_id is null then
      insert into public.tournament_entries (
        tournament_id,
        event_id,
        registration_id,
        name,
        club,
        status
      )
      values (
        v_reg.tournament_id,
        v_reg.event_id,
        v_reg.id,
        coalesce(nullif(trim(v_reg.team_name), ''), v_athlete.full_name),
        nullif(trim(v_reg.club), ''),
        'confirmed'
      )
      returning id into v_entry_id;
    else
      update public.tournament_entries
      set status = 'confirmed'
      where id = v_entry_id;
    end if;

    insert into public.tournament_entry_members (entry_id, athlete_id, member_order)
    values (v_entry_id, v_reg.athlete_id, 1)
    on conflict do nothing;

    if v_event.event_type in ('md', 'wd', 'xd')
       and v_partner_id is not null
       and v_partner_id is distinct from v_reg.athlete_id then
      insert into public.tournament_entry_members (entry_id, athlete_id, member_order)
      values (v_entry_id, v_partner_id, 2)
      on conflict do nothing;
    end if;

    insert into public.activity_logs (user_id, tournament_id, action, details)
    values (
      auth.uid(),
      v_reg.tournament_id,
      'CONFIRM_MANUAL_REGISTRATION',
      jsonb_build_object(
        'registration_id', v_reg.id,
        'entry_id', v_entry_id,
        'event_id', v_reg.event_id,
        'payment_status', v_pay_status,
        'payment_amount', v_pay_amount,
        'payment_ref', v_reg.payment_ref,
        'admin_notes', v_clean_note
      )
    );

    return jsonb_build_object(
      'success', true,
      'registration_id', v_reg.id,
      'status', 'approved',
      'payment_status', v_pay_status,
      'entry_id', v_entry_id,
      'reviewed_at', v_now,
      'admin_notes', coalesce(v_clean_note, v_reg.admin_notes)
    );
  else
    v_reason := coalesce(v_clean_note, 'BTC hủy hồ sơ nhập thủ công');

    update public.tournament_registrations
    set status = 'rejected',
        waitlist_expires_at = null,
        reviewed_at = v_now,
        reviewed_by = auth.uid(),
        admin_notes = v_reason
    where id = v_reg.id;

    insert into public.activity_logs (user_id, tournament_id, action, details)
    values (
      auth.uid(),
      v_reg.tournament_id,
      'CANCEL_MANUAL_REGISTRATION',
      jsonb_build_object(
        'registration_id', v_reg.id,
        'event_id', v_reg.event_id,
        'payment_ref', v_reg.payment_ref,
        'reason', v_reason
      )
    );

    return jsonb_build_object(
      'success', true,
      'registration_id', v_reg.id,
      'status', 'rejected',
      'payment_status', v_reg.payment_status,
      'entry_id', null,
      'reviewed_at', v_now,
      'admin_notes', v_reason
    );
  end if;
end;
$$;

revoke all on function public.add_manual_vt_entries(uuid, jsonb, text, text) from public, anon;
revoke all on function public.confirm_manual_vt_registration(uuid, boolean, boolean, text) from public, anon;
grant execute on function public.add_manual_vt_entries(uuid, jsonb, text, text) to authenticated;
grant execute on function public.confirm_manual_vt_registration(uuid, boolean, boolean, text) to authenticated;

notify pgrst, 'reload schema';

commit;
